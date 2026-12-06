// The words a plan of work's card says about money (docs/features/live-agent.md § Plan of work), shared by the
// stepper (WorkPlanCard) and the Book card (simple/BookCard, KID-4): a row's price, what is left, and a spend button's
// accessible name. In this person's terms: a governed person reads a share of their usage, never $.

import type { WorkPlan, WorkStep } from '../../../../shared/comic/doc';
import { isPaidStep } from '../../../../shared/comic/workPlan';
import type { CostFormat } from '../cost';

/** A row's price in this person's terms: "Free", "≈ $0.48" (or "≈2% of your usage"), and the at-most when higher. */
export const stepPriceText = (step: Pick<WorkStep, 'usd' | 'maxUsd'>, cost: CostFormat): string => {
  if (!isPaidStep(step)) return 'Free';
  const max = step.maxUsd && step.maxUsd > step.usd ? step.maxUsd : 0;
  return max ? `${cost.approx(step.usd)}, up to ${cost.exact(max)}` : cost.approx(step.usd);
};

/**
 * A spend button's accessible name: exactly what it shows first, so a voice-control user can say what they see
 * (WCAG 2.5.3 label in name), then what the press covers.
 */
export const spendButtonName = (shown: string, covers: string): string => `${shown}, ${covers}`;

/** The footer's "left": a share for a governed person, an own key's dollars, nothing when nothing reports it. */
export const leftText = (left: WorkPlan['left'] | undefined, cost: CostFormat): string | null => {
  if (!left) return null;
  if (typeof left.pct === 'number' && Number.isFinite(left.pct)) return `${Math.max(0, Math.round(left.pct * 10) / 10)}% of your usage left`;
  if (!cost.governed && typeof left.usd === 'number' && Number.isFinite(left.usd)) return `${cost.exact(left.usd)} left on your key`;
  return null;
};
