// Planning states its cost (docs/features/cost-optimization.md § Planning states its cost): the line beside "Draft it
// for me" on Home and "Draft page plan" in the studio says what the writer's plan of the idea uses before the tap.
// The pages are the ones the draft will plan (shared/comic/draftLength.ts, the server's own reading), priced at the
// person's price book (shared planUsd: the book's observed planning rate, the platform markup unless their own key
// pays), with the bound the server checks the balance against and the Director's own offer states (PLAN_WRITER_PASSES:
// the pass and its repairs). The words are the person's: a share of the usage for governed people (never $), a price
// for an own key.

import type { BookShape } from '../../../shared/comic/bookShape';
import { DEFAULT_FORMAT, type Format } from '../../../shared/comic/doc';
import { draftPageCount } from '../../../shared/comic/draftLength';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { PLAN_WRITER_PASSES, planUsd } from '../../../shared/comic/priceBook';
import { UNKNOWN_USAGE_SHARE, amountInSentence } from '../../../services/costDisplay';
import type { AllowanceStatus } from '../../../services/usageAllowance';
import type { CostFormat } from './cost';

export interface PlanningQuote {
  /** The pages the draft plans: a stated length or format line in the idea, else the comic's own count. */
  pages: number;
  /** One planning pass for those pages, as charged to this person. */
  usd: number;
  /** The most planning can use: the pass and its repairs (PLAN_WRITER_PASSES), the bound the balance check uses. */
  maxUsd: number;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * What planning a draft of `idea` costs. `pageCount` is the comic's own count (a new comic has the default), or
 * `format` the comic's whole format; `maxPages` the person's page limit (StudioCaps.maxPages), which the draft never
 * plans past. `shape`: the book the draft takes (shared bookShape draftShape: a kids audience, a young creator), so a
 * bedtime story's quote is its 4 pages, as the server's draft plans them.
 */
export const planningQuote = (
  idea: string,
  opts: {
    byok: boolean;
    prices?: Pick<PriceBook, 'text'> | null;
    pageCount?: number;
    format?: Partial<Format>;
    maxPages?: number;
    shape?: Pick<BookShape, 'pages' | 'lengths' | 'young'> | null;
  }
): PlanningQuote => {
  const format = { ...(opts.format || {}), pageCount: opts.format?.pageCount || opts.pageCount || DEFAULT_FORMAT.pageCount };
  const pages = draftPageCount({ format }, idea, opts.maxPages || DOC_LIMITS.pages, opts.shape);
  const usd = planUsd(pages, opts.byok, opts.prices);
  return { pages, usd, maxUsd: round4(PLAN_WRITER_PASSES * usd) };
};

/** The bound in the same words, without repeating "about" or "of your usage" ("$0.12", "6%"). */
const boundWords = (spoken: string, governed: boolean): string => {
  const bare = spoken.replace(/^about /, '');
  return governed ? bare.replace(/ of your usage$/, '') : bare;
};

/**
 * "Planning 6 pages uses about $0.04, up to $0.12 if the plan needs a repair." · "Planning 6 pages uses about 2% of
 * your usage, up to 6% if the plan needs a repair." · "Planning 6 pages uses a little of your usage, more if the plan
 * needs a repair." (governed, share not known yet) · "Planning is free."
 */
export const planningCostText = ({ pages, usd, maxUsd }: PlanningQuote, cost: Pick<CostFormat, 'spoken' | 'governed'>): string => {
  const amount = cost.spoken(usd);
  if (amount === 'free') return 'Planning is free.';
  const planning = `Planning ${pages === 1 ? '1 page' : `${pages} pages`} uses ${amountInSentence(amount)}`;
  if (amount === UNKNOWN_USAGE_SHARE) return `${planning}, more if the plan needs a repair.`;
  const most = cost.spoken(maxUsd);
  // A bound that reads the same as the pass (or below the smallest share shown) adds nothing worth saying.
  if (most === amount || /^less than /.test(most) || maxUsd <= usd) return `${planning}.`;
  return `${planning}, up to ${boundWords(most, cost.governed)} if the plan needs a repair.`;
};

/**
 * Whether a new comic's planning runs on the person's own key, so Home can word it in dollars. Planning is a writer
 * call, and text runs OpenRouter-first (server jobs.ts spendIsByok): it is the person's own key only when their
 * OpenRouter key is on the account (accountKeys injects it) and the allowance does not cover the call (turned off, or
 * used up with the automatic fallback). A Gemini-only key leaves the platform's OpenRouter key in place, so that
 * planning is the allowance's, and a governed person reads a share, never a dollar figure. No status yet: the allowance.
 */
export const planningOnOwnKey = (
  status: Pick<AllowanceStatus, 'usePlatformAllowance' | 'exhausted' | 'byokFallbackMode'> | null | undefined,
  hasOpenRouterKey: boolean
): boolean => {
  if (!status || !hasOpenRouterKey) return false;
  return status.usePlatformAllowance === false || (status.exhausted && status.byokFallbackMode === 'auto');
};

/**
 * The read a draft with drawings starts with (STY-2, docs/features/style-from-drawings.md § New comic), in the same
 * words as the planning line it follows: "Studying your 3 drawings first uses about 0.1% of your usage." The amount is
 * the one price function's (shared priceBook.ts estimateStyleRead, as the plan row and the gate price it); the person's
 * terms come from `cost` (a share for governed people, never $). Null without drawings.
 */
export const styleReadCostText = (count: number, usd: number, cost: Pick<CostFormat, 'spoken'>): string | null => {
  if (!(count > 0)) return null;
  const what = count === 1 ? 'your drawing' : `your ${count} drawings`;
  const amount = cost.spoken(usd);
  if (amount === 'free') return `Studying ${what} first is free.`;
  return `Studying ${what} first uses ${amountInSentence(amount)}.`;
};
