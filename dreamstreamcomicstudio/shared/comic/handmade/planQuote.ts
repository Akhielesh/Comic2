// What the storyboard costs right now, and how long it will be: the ONE quote the Storyboard button shows and the server
// gates and charges against (handmade_plan), so the two never disagree (tests lock them). Pure.

import type { ComicDoc } from '../doc.js';
import { DOC_LIMITS } from '../limits.js';
import { estimateVerbatimPlan, type SpendEstimate } from '../models.js';
import { buildSource, type SourceBook } from './source.js';
import { pageOptionsOf, planPartsOf, type PlanLength } from './verbatim.js';
import { storyboardBlock } from './planBlock.js';

export { wordsChangedSinceConfirm } from './planBlock.js';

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
  // The one rule for what can be planned (planBlock.ts): the draft's claim, its offer and "Needs you" read it too.
  const blocked = storyboardBlock(book, src);
  return { estimate: estimateVerbatimPlan(words, pages, { byok: opts.byok, parts }), pages, words, parts, options, blocked };
}
