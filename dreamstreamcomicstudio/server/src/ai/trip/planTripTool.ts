// plan_trip as a chat turn offers it: the trip engine, with a small model on the turn's own credentials to copy facts
// out of pages (pull.ts). Built by routes/chat.ts like the other tools that run models, so the registry never imports
// the chat. Everything it spends is metered here and billed to the turn, however the run ends.

import type { TripChatContext } from '../../../../shared/trip/context.js';
import { pickTextModel, TEXT_FALLBACK } from '../autoRouter.js';
import { runChat } from '../chat.js';
import { isFreeModelId } from '../privacy/connectorData.js';
import { connectorPrivacyActive } from '../privacy/scope.js';
import type { AIProviderId } from '../providers/types.js';
import type { ChatTool, ToolContext, ToolExecResult } from '../tools/types.js';
import { createUsageMeter, spentUsageOf } from '../usage.js';
import type { AskModel } from './pull.js';
import { homeOf, PLAN_TRIP_DESCRIPTION, PLAN_TRIP_TOOL_NAME, planTripParameters, runPlanTrip, type PlanTripDeps } from './tripTool.js';

export { PLAN_TRIP_TOOL_NAME };

/** The models a run may use, and whether any of them may cost money. */
export interface TripModels {
  /** The turn's own model. */
  model: string;
  /** The paid net the turn reserved for. */
  fallbackModel?: string;
  /** Free models only: nothing paid, not even as a retry. */
  noPaidRetry?: boolean;
  /** The turn's chain, for a free run to route past a model that is down. */
  fallbackModels?: string[];
}

export interface PlanTripToolContext extends TripModels {
  provider: AIProviderId;
  apiKey: string;
  toolContext?: ToolContext;
  /** The trip on this chat's board (tripContext.ts sanitizeTripContext). */
  trip?: TripChatContext;
  run?: PlanTripDeps['run'];
  limitMs?: number;
}

/**
 * The most model calls one turn makes for its trip. Eight towns with food rules ask 28, and past the limit nobody reads
 * the pages of the last sections. The turn's hold is sized for all of them (routes/chat.ts tripHoldUsd).
 */
export const TRIP_MODEL_CALLS = 32;
/** What one of them reads and writes at most, on average: pull.ts sends pages worth 14,000 letters of English. */
export const TRIP_CALL_INPUT_TOKENS = 4_500;
export const TRIP_CALL_OUTPUT_TOKENS = 1_500;
const CALL_MAX_OUTPUT_TOKENS = 2_400;
/** One slow call must not hold the board: its section says what is missing instead. */
const CALL_TIMEOUT_MS = 10_000;
/** How long to wait, once the run is over, for cut-off calls to say what they used. */
const LAST_COUNT_MS = 1_000;
/** One try, and two more when a place was not known or a map did not answer. */
const MOST_TRIES = 3;

/**
 * The model that copies facts. A paid turn uses the small paid model it reserved for, not a free one: a plan asks a
 * dozen things at once, more than a free model's shared limit lets through, and the person is waiting. A free turn
 * stays free. Inside a connected-account turn no free model may take a call (the rule of ai/agents/delegate.ts).
 */
const workerFor = async (ctx: PlanTripToolContext): Promise<string> => {
  // The picker answers with one gateway's ids: any other provider is asked with the model the person chose.
  if (ctx.provider !== 'openrouter') return ctx.model;
  if (ctx.noPaidRetry) {
    return connectorPrivacyActive() && !isFreeModelId(ctx.model) ? ctx.model : pickTextModel({ costPref: 'free-only' }).catch(() => ctx.model);
  }
  return ctx.fallbackModel && !isFreeModelId(ctx.fallbackModel) ? ctx.fallbackModel : TEXT_FALLBACK;
};

const ONE_AT_A_TIME =
  'One message plans one trip, and this one is already being planned or on their screen. Do not call plan_trip again now. ' +
  'If they asked for another trip as well, say that this one is ready and offer to plan the other in the next message.';

/** The tool of one turn. A plan is most of what the turn holds money for, so the turn makes one board. */
export const makePlanTripTool = (ctx: PlanTripToolContext): ChatTool => {
  let calls = 0;
  let tries = 0;
  let busy = false;
  let made: ToolExecResult | undefined;

  const plan: ChatTool['execute'] = async (args, signal, live) => {
    const meter = createUsageMeter();
    const over = new AbortController();
    const stop = signal ? AbortSignal.any([signal, over.signal]) : over.signal;
    const open = new Set<Promise<unknown>>();
    const worker = workerFor(ctx);

    const askOnce = async (system: string, user: string, maxTokens: number): Promise<string | null> => {
      const model = await worker;
      if (stop.aborted) return null;
      const chain = ctx.noPaidRetry && isFreeModelId(model) ? [model, ...(ctx.fallbackModels ?? []).filter((m) => m !== model && isFreeModelId(m))].slice(0, 3) : undefined;
      try {
        const reply = await runChat({
          provider: ctx.provider,
          apiKey: ctx.apiKey,
          model,
          systemOverride: system,
          messages: [{ role: 'user', content: user }],
          temperature: 0,
          maxTokens: Math.max(1, Math.min(CALL_MAX_OUTPUT_TOKENS, Math.round(maxTokens) || CALL_MAX_OUTPUT_TOKENS)),
          timeoutMs: CALL_TIMEOUT_MS,
          signal: stop,
          // Streamed, so a stop ends the request instead of paying for the rest of it.
          onDelta: () => undefined,
          autoRouted: true,
          ...(ctx.noPaidRetry ? { noPaidRetry: true } : {}),
          ...(chain ? { fallbackModels: chain } : {})
        });
        meter.addNested(reply.usage);
        return reply.text.trim() ? reply.text : null;
      } catch (err) {
        // A call that failed or was cut off may still have been paid for.
        meter.addNested(spentUsageOf(err));
        return null;
      }
    };
    const ask: AskModel = (system, user, maxTokens) => {
      if (calls >= TRIP_MODEL_CALLS || stop.aborted) return Promise.resolve(null);
      calls += 1;
      const call = askOnce(system, user, maxTokens);
      open.add(call);
      void call.finally(() => open.delete(call));
      return call;
    };

    return runPlanTrip(
      args,
      {
        ask,
        home: homeOf(ctx.toolContext),
        trip: ctx.trip,
        tier: ctx.noPaidRetry ? 'free' : 'paid',
        run: ctx.run,
        limitMs: ctx.limitMs,
        spent: async () => {
          over.abort();
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([Promise.allSettled([...open]), new Promise((r) => (timer = setTimeout(r, LAST_COUNT_MS)))]);
          clearTimeout(timer);
          return meter.calls ? meter.usage(PLAN_TRIP_TOOL_NAME) : undefined;
        }
      },
      signal,
      live
    );
  };

  return {
    name: PLAN_TRIP_TOOL_NAME,
    description: PLAN_TRIP_DESCRIPTION,
    parameters: planTripParameters(Boolean(ctx.trip)),
    execute: async (args, signal, live) => {
      // What was found is told again, so a model that asks twice never has to answer without it.
      if (made) return { content: `${ONE_AT_A_TIME}\n\n${made.content}` };
      if (busy) return { content: ONE_AT_A_TIME, failure: 'input' };
      if (tries >= MOST_TRIES) return { content: 'The trip could not be planned in this message. Say in one line what is missing and ask for it. Do not plan from memory.', failure: 'input' };
      busy = true;
      tries += 1;
      try {
        const out = await plan(args, signal, live);
        if (out.artifacts?.length) made = out;
        return out;
      } finally {
        busy = false;
      }
    }
  };
};
