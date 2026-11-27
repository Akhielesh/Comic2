// What the storyboard costs right now, and how long it will be: the ONE quote the Storyboard button shows and the server
// gates and charges against (handmade_plan), so the two never disagree (tests lock them). Pure.

import type { ComicDoc } from '../doc.js';
import type { HandmadeBook } from './types.js';
import { DOC_LIMITS } from '../limits.js';
import { estimateVerbatimPlan, type SpendEstimate } from '../models.js';
import { buildSource, sourceHashOf, type SourceBook } from './source.js';
import { pageOptionsOf, planPartsOf, type PlanLength } from './verbatim.js';

export interface HandmadePlanQuote {
  estimate: SpendEstimate;
  /** Pages the storyboard is planned at. */
  pages: number;
  /** The words it arranges. */
  words: number;
  /** The parts the planner arranges one by one. */
  parts: number;
  /** The three lengths the length control offers. */
  options: Record<PlanLength, number>;
  /** Why it cannot be made yet (in words), or null. */
  blocked: string | null;
}

/**
 * The words were edited (or their choices changed) after Confirm: they have not passed the text check, so nothing is
 * made from them until they are confirmed again (the Check step says "Changed since you confirmed").
 */
export const wordsChangedSinceConfirm = (book: HandmadeBook, src?: SourceBook | null): boolean =>
  !!book.text?.confirmedAt && !!book.text.hash && book.text.hash !== sourceHashOf(src ?? buildSource(book));

/** The storyboard's quote: `pages` long (clamped to what the book allows), else the book's balanced length. */
export function quoteHandmadePlan(doc: Pick<ComicDoc, 'handmade' | 'pages'>, opts: { byok: boolean; pages?: number; src?: SourceBook }): HandmadePlanQuote {
  const book = doc.handmade;
  const src = opts.src ?? (book ? buildSource(book) : null);
  const options = src ? pageOptionsOf(src, DOC_LIMITS.pages) : { roomier: 1, balanced: 1, fewer: 1 };
  const floor = src ? Math.max(1, src.scenes.length) : 1;
  const want = typeof opts.pages === 'number' && Number.isFinite(opts.pages) ? Math.round(opts.pages) : options.balanced;
  const pages = Math.max(floor, Math.min(DOC_LIMITS.pages, want));
  const parts = src ? planPartsOf(src, pages).length : 1;
  const words = src?.words ?? 0;
  const blocked = !book
    ? 'This comic has no handmade book.'
    : !book.text?.confirmedAt
      ? 'Confirm the words first: the storyboard keeps every one of them.'
      : wordsChangedSinceConfirm(book, src)
        ? 'Confirm the words again first: they changed since you confirmed them.'
        : !words
          ? 'There are no words to arrange yet.'
          : null;
  return { estimate: estimateVerbatimPlan(words, pages, { byok: opts.byok, parts }), pages, words, parts, options, blocked };
}
