// plan_trip for callers without a model to lend it: a recipe or one of the agent team (tools/registry.ts). The same
// research and the same board as in a chat turn, except that nothing is copied out of pages in prose: what only stands
// there comes back as missing, with its link. A chat turn gets ai/trip/planTripTool.ts instead (routes/chat.ts).

import { homeOf, PLAN_TRIP_DESCRIPTION, PLAN_TRIP_TOOL_NAME, planTripParameters, runPlanTrip } from '../trip/tripTool.js';
import type { ChatTool, ToolContext } from './types.js';

export const makePlanTripTool = (ctx?: ToolContext): ChatTool => ({
  name: PLAN_TRIP_TOOL_NAME,
  description: PLAN_TRIP_DESCRIPTION,
  parameters: planTripParameters(false),
  execute: (args, signal, live) => runPlanTrip(args, { ask: async () => null, home: homeOf(ctx) }, signal, live)
});
