// While the Book card waits, or the book it started is being drawn, nothing on the board has a price
// (docs/features/direct.md § One thing for sale at a time). Pure: the Pages tab and the cover's own designer ask it.

import type { ComicDoc } from '../../../shared/comic/doc';
import { everyPageHasPicture, pageChanged } from '../../../shared/comic/direct/pictured';
import { quoteRenderPages } from '../../../shared/comic/plan';
import { isPlanLive, OFFER_WAIT_WORDS, offerOpen, offerWaits, remainingSteps } from '../../../shared/comic/workPlan';

export interface BookHold {
  /** The one line that stands where a draw button would. */
  words: string;
  /** The Book card has something to approve: the board offers the way to it. */
  offered: boolean;
}

/**
 * What draws the comic instead of the board, or null: the Book card with something paid still to do, or its run (going
 * or paused) with pages or the cover left. An offer whose book was drawn another way since holds nothing. `planning`: the
 * pages are being written again right now (studio.writingPages), so the card has no price yet.
 */
export const bookHold = (doc: ComicDoc, live: { planning?: boolean } = {}): BookHold | null => {
  const plan = isPlanLive(doc.workPlan) ? doc.workPlan! : null;
  if (!plan) return null;
  if (plan.status === 'proposed') {
    if (!offerOpen(doc)) return null;
    const wait = offerWaits(doc, live);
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

/** The pages of a drawn book are being drawn again. */
export const pagesRedrawing = (doc: ComicDoc): boolean => everyPageHasPicture(doc) && doc.pages.some((p) => p.render.status === 'queued' || p.render.status === 'rendering');

/**
 * Why the cover's own page shows no price, in one line, or null: the Book card or its run, its own open approval, or the
 * pages being drawn again. That run may draw a character's picture first, and a cover drawn before it would be out of date
 * at once and paid for twice.
 */
export const coverHold = (doc: ComicDoc, live: { planning?: boolean } = {}): string | null =>
  bookHold(doc, live)?.words ??
  (doc.gate?.status === 'open' && doc.gate.action.type === 'render_cover' ? 'The cover waits for your yes in the chat.' : null) ??
  (pagesRedrawing(doc) ? 'Your pages are being drawn again. The cover comes after them.' : null);

/** Changed pages wait, and drawing them brings a new character picture first: a cover drawn now would show the old one. */
export const coverTooEarly = (doc: ComicDoc, byok = false): boolean =>
  doc.pages.some((p) => pageChanged(doc, p)) &&
  quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {} }).sheetIds.length > 0;
