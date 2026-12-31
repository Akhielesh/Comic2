// While the Book card waits, or the book it started is being drawn, nothing on the board has a price
// (docs/features/direct.md § One thing for sale at a time). Pure: the Pages tab and the cover's own designer ask it.

import type { ComicDoc } from '../../../shared/comic/doc';
import { isPlanLive, OFFER_WAIT_WORDS, offerOpen, offerWaits, remainingSteps } from '../../../shared/comic/workPlan';

export interface BookHold {
  /** The one line that stands where a draw button would. */
  words: string;
  /** The Book card has something to approve: the board offers the way to it. */
  offered: boolean;
}

/**
 * What draws the comic instead of the board, or null: the Book card with something paid still to do, or its run (going
 * or paused) with pages or the cover left. An offer whose book was drawn another way since holds nothing.
 */
export const bookHold = (doc: ComicDoc): BookHold | null => {
  const plan = isPlanLive(doc.workPlan) ? doc.workPlan! : null;
  if (!plan) return null;
  if (plan.status === 'proposed') {
    if (!offerOpen(doc)) return null;
    const wait = offerWaits(doc);
    if (wait === 'looks') return { words: 'Pick a look in the chat first.', offered: false };
    // The card itself shows no Approve yet: the board says what it waits for, in the card's own words.
    if (wait) return { words: OFFER_WAIT_WORDS[wait], offered: false };
    return { words: 'Your Book card has the price. Approve it in the chat.', offered: true };
  }
  const left = remainingSteps(plan);
  const pages = left.some((s) => s.kind === 'pages');
  if (!pages && !left.some((s) => s.kind === 'cover')) return null;
  if (plan.status === 'paused') return { words: 'The drawing is paused. Resume or end it in the chat.', offered: false };
  if (left.some((s) => s.kind === 'plan')) return { words: 'Your pages are being written first, then drawn.', offered: false };
  return { words: pages ? 'Your pages are being drawn, one step after another.' : 'Your cover is being drawn.', offered: false };
};
