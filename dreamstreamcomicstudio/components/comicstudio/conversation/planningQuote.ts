// Planning states its cost (docs/features/cost-optimization.md § Planning states its cost): the line beside "Draft it
// for me" on Home and "Draft page plan" in the studio says what the writer's plan of the idea uses before the tap.
// The pages are the ones the draft will plan (shared/comic/draftLength.ts, the server's own reading), priced at the
// person's price book (shared planUsd: the book's observed planning rate, the platform markup unless their own key
// pays). The words are the person's: a share of the usage for governed people (never $), a price for an own key.

import { DEFAULT_FORMAT } from '../../../shared/comic/doc';
import { draftPageCount } from '../../../shared/comic/draftLength';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { planUsd } from '../../../shared/comic/priceBook';
import { amountInSentence } from '../../../services/costDisplay';
import type { CostFormat } from './cost';

export interface PlanningQuote {
  /** The pages the draft plans: a stated length or format line in the idea, else the comic's own count. */
  pages: number;
  /** One planning pass for those pages, as charged to this person. */
  usd: number;
}

/**
 * What planning a draft of `idea` costs. `pageCount` is the comic's own count (a new comic has the default);
 * `maxPages` the person's page limit (StudioCaps.maxPages), which the draft never plans past.
 */
export const planningQuote = (
  idea: string,
  opts: { byok: boolean; prices?: Pick<PriceBook, 'text'> | null; pageCount?: number; maxPages?: number }
): PlanningQuote => {
  const pages = draftPageCount({ format: { pageCount: opts.pageCount || DEFAULT_FORMAT.pageCount } }, idea, opts.maxPages || DOC_LIMITS.pages);
  return { pages, usd: planUsd(pages, opts.byok, opts.prices) };
};

/** "Planning 6 pages uses about 2% of your usage." · "Planning 6 pages uses about $0.04." · "Planning is free." */
export const planningCostText = ({ pages, usd }: PlanningQuote, cost: Pick<CostFormat, 'spoken'>): string => {
  const amount = cost.spoken(usd);
  if (amount === 'free') return 'Planning is free.';
  return `Planning ${pages === 1 ? '1 page' : `${pages} pages`} uses ${amountInSentence(amount)}.`;
};
