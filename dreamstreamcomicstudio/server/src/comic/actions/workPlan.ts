// The plan of work's card actions (docs/features/live-agent.md § Plan of work; server/src/comic/workPlan.ts runs it).
//
// approve_work_plan is the one approval of the whole plan (from the card only: DRAFT_CARD_ACTION_TYPES keeps it off
// chips); decline_work_plan is "Not now" on an offered plan and "End plan" on a paused one; resume_work_plan continues a
// paused plan under the same approval (the paused card's Resume, carrying the rest it showed as its quote); offer_book is
// "Show my book" on an answered card: the same offer again, priced now. None is a spend itself: every paid step inside goes through the ordinary entry points (startAction →
// decideSpend → gateDecision, planPages) with the plan's approval as its confirmation.

import type { StudioAction } from '../../../../shared/comic/ops.js';
import type { ActionHandler } from '../extensions.js';
import { StudioError } from '../types.js';
import { approveWorkPlan, declineWorkPlan, offerBookAgain, resumeWorkPlan } from '../workPlan.js';

type Approve = Extract<StudioAction, { type: 'approve_work_plan' }>;

/** A plan id from the card, or a 400 (nothing is changed). */
const planIdOf = (action: StudioAction): string => {
  const planId = (action as { planId?: unknown }).planId;
  if (typeof planId !== 'string' || !planId || planId.length > 64) {
    throw new StudioError('BAD_REQUEST', 'That card could not be read. Nothing was changed.', { status: 400 });
  }
  return planId;
};

export const WORK_PLAN_ACTIONS: ActionHandler[] = [
  {
    type: 'approve_work_plan',
    spend: false,
    async run(ctx, action, opts) {
      const a = action as Approve;
      return approveWorkPlan(ctx, { ...a, planId: planIdOf(action) }, opts);
    }
  },
  {
    type: 'decline_work_plan',
    spend: false,
    async run(ctx, action) {
      return declineWorkPlan(ctx, planIdOf(action));
    }
  },
  {
    type: 'offer_book',
    spend: false,
    async run(ctx, _action, opts) {
      return offerBookAgain(ctx, opts);
    }
  },
  {
    type: 'resume_work_plan',
    spend: false,
    async run(ctx, action, opts) {
      const quotedUsd = (action as Extract<StudioAction, { type: 'resume_work_plan' }>).quotedUsd;
      return resumeWorkPlan(ctx, planIdOf(action), opts, typeof quotedUsd === 'number' && Number.isFinite(quotedUsd) ? quotedUsd : undefined);
    }
  }
];
