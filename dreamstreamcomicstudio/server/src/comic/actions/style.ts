// The style read's action (style-from-drawings.md § What I learned from your drawings):
//
//   read_style {quotedUsd}   SPEND (text), a direct ask like handmade_read: "Read my drawings · ≈X" on the Look card, the
//                            Director's read_style tool, and a plan of work's first row (workPlan.ts). The quote is shared
//                            estimateStyleRead (style/readRun.ts quoteStyleRead), runFeatureAction gates it (the tap that
//                            states its price is the confirmation within the big-spend line; past it, confirm 'always' or
//                            a budget, the standard approval card), and the balance check always runs. The same drawings
//                            again cost nothing and call nothing.

import type { StudioAction } from '../../../../shared/comic/ops.js';
import type { ActionHandler } from '../extensions.js';
import { estimateStyleReadAction, runStyleRead, styleReadUnavailable } from '../style/readRun.js';

type ReadStyleAction = Extract<StudioAction, { type: 'read_style' }>;

const readStyleHandler: ActionHandler<ReadStyleAction> = {
  type: 'read_style',
  spend: true,
  directAsk: true,
  unavailable: (ctx) => styleReadUnavailable(ctx),
  estimate: (ctx, action) => estimateStyleReadAction(ctx, action),
  run: runStyleRead
};

export const STYLE_ACTIONS: ActionHandler[] = [readStyleHandler] as unknown as ActionHandler[];
