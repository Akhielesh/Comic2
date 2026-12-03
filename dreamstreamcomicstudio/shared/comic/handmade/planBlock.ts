// Handmade Books: why a book's storyboard cannot be made yet, in words, or null. The ONE rule the storyboard's quote
// (planQuote.ts: the bench's Make the storyboard and the server's handmade_plan), the Director draft's claim and offer
// (routes/comic.ts draftStartBlock), the chat's offer card (DraftOfferCard draftOfferBlock) and "Needs you"
// (attention.ts) read, so none of them offers what another refuses. Pure, server-safe and light: the words only, no
// prices (planQuote.ts adds those), so the stage and attention can read it without the price list.

import type { HandmadeBook } from './types.js';
import { buildSource, sourceHashOf, type SourceBook } from './source.js';

/**
 * The words were edited (or their choices changed) after Confirm: they have not passed the text check, so nothing is
 * made from them until they are confirmed again (the Check step says "Changed since you confirmed").
 */
export const wordsChangedSinceConfirm = (book: HandmadeBook, src?: SourceBook | null): boolean =>
  !!book.text?.confirmedAt && !!book.text.hash && book.text.hash !== sourceHashOf(src ?? buildSource(book));

/** Why the storyboard of `book` can't be made now (in words), or null. `src`: the book's source when already built. */
export const storyboardBlock = (book: HandmadeBook | undefined, src?: SourceBook | null): string | null => {
  if (!book) return 'This comic has no handmade book.';
  if (!book.text?.confirmedAt) return 'Confirm the words first: the storyboard keeps every one of them.';
  const source = src ?? buildSource(book);
  if (wordsChangedSinceConfirm(book, source)) return 'Confirm the words again first: they changed since you confirmed them.';
  if (!source.words) return 'There are no words to arrange yet.';
  return null;
};
