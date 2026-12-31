// What plan_trip does around the engine: which trip is being changed, what the screen hears while it runs, and an
// honest answer however it ends. Finished, stopped, late or broken, what was found stays on the board in the same
// place and what was not is said.
//
// Nothing here imports the chat: the tool registry uses it too (tools/travel.ts), and the chat imports the registry.
// The version with a model of its own is planTripTool.ts.

import type { ApiUsage } from '../../../../apiTypes.js';
import type { TripChatContext } from '../../../../shared/trip/context.js';
import type { TripBoardData, TripBrief } from '../../../../shared/trip/types.js';
import { plannedNights } from '../../../../shared/trip/when.js';
import type { ToolContext, ToolExecResult, ToolLive } from '../tools/types.js';
import { PLAN_TRIP_PARAMETERS, PLAN_TRIP_TOOL_NAME } from './args.js';
import type { TripRun, TripRunDeps } from './contract.js';
import type { AskModel } from './pull.js';

export { PLAN_TRIP_TOOL_NAME };

/** The engine keeps its own, shorter limit. This one is for an engine that does not come back at all. */
export const TRIP_LIMIT_MS = 45_000;

export const PLAN_TRIP_DESCRIPTION =
  'Research and plan a trip: flights, trains, buses and rides, stays, food that fits a diet, sights, past weather, holidays, entry rules, money, news and photos, ' +
  'looked up at the same time from live services and real pages. Shows one trip board with a time slider, a map, a day plan and a source for every fact, and returns what was found and what was not. ' +
  'Use it for any trip, for a fare or a route between two places, for where to stay, and to change the trip already on the board. ' +
  'Pass only what the person said or plainly wants: it finds the prices, times and places itself.';

const { properties: GIVEN } = PLAN_TRIP_PARAMETERS;
/** With a trip on the board, a call carries only what changed: what it names is added, and only `drop` takes something off. */
export const planTripParameters = (hasTrip: boolean): Record<string, unknown> =>
  hasTrip
    ? {
        ...PLAN_TRIP_PARAMETERS,
        properties: {
          ...GIVEN,
          stops: { ...GIVEN.stops, description: `Only when the route changes, and then the whole route as it is after the change, in order, the places that stay included: a place left out comes off the trip. ${GIVEN.stops.description}` },
          diet: { ...GIVEN.diet, description: 'A food rule they add now. The ones of the trip are kept without being repeated.' },
          drop: {
            type: 'array', items: { type: 'string' },
            description: 'What of CURRENT TRIP no longer holds, in the words it uses there: a food rule, a wish, a thing to avoid, a way of travelling ("eggless", "Inca museum", "train"). The only way to take something off. A food rule only when they say themselves that it does not hold any more.'
          },
          newTrip: { type: 'boolean', description: 'true when this is another trip. Leave out to change the trip on the board: then pass only what changed, the rest is kept.' }
        },
        required: []
      }
    : { ...PLAN_TRIP_PARAMETERS };

/**
 * The trip being changed, as the person left it: on the dates and with the nights the slider shows them. A night on the way
 * to a town belongs to that town here: written back without it, the next plan would lose that night once more.
 */
const baseOf = ({ tripId, brief, when, air }: TripChatContext): { tripId: string; brief: TripBrief } =>
  when
    ? { tripId, brief: { ...brief, stops: brief.stops.map((s, i) => ({ ...s, nights: plannedNights(brief, { ...when, ...air })?.[i] ?? s.nights })), start: when.start, nights: when.nights } }
    : { tripId, brief };

export const homeOf = (ctx?: ToolContext): TripRunDeps['home'] => {
  if (!ctx?.location && !ctx?.timezone) return undefined;
  const { city, region, country, lat, lng } = ctx.location ?? {};
  return { city, region, country, lat, lng, timezone: ctx.timezone };
};

/** A board that will not get any further: nothing on it still says it is being worked on. */
const settledBoard = (board: TripBoardData, why: string): TripBoardData => ({
  ...structuredClone(board),
  status: board.status.map((s) => (s.state === 'waiting' || s.state === 'working' ? { ...s, state: 'none' as const, note: why } : { ...s }))
});

const onScreen = (board: TripBoardData): string =>
  `${board.brief.title}, ${board.brief.nights} ${board.brief.nights === 1 ? 'night' : 'nights'}, ${board.sources.length} ${board.sources.length === 1 ? 'source' : 'sources'}`;

// The model reads a tool's text as data, so this states how things stand; how to answer is in tripGuidance.ts.
const HOW_IT_STANDS =
  'The board is on their screen, with the days, the map and every link. Only the figures below were found, each with its link. ' +
  'What is listed as missing was not published or could not be reached, so it is not known.';

const sectionsInWords = (board: TripBoardData): string =>
  board.status.map((s) => `- ${s.key}: ${s.state === 'ready' ? 'found' : s.state === 'partial' ? 'partly found' : 'not found'}${s.note ? `. ${s.note}` : ''}`).join('\n');

const cardsAndSources = (board: TripBoardData): Pick<ToolExecResult, 'artifacts' | 'citations'> => ({
  artifacts: [{ type: 'trip_board', data: board }],
  citations: board.sources.map(({ key: _key, ...page }) => page)
});

export interface PlanTripDeps {
  ask: AskModel;
  home?: TripRunDeps['home'];
  /** The trip on this chat's board. */
  trip?: TripChatContext;
  /** Which kind of model `ask` is (TripRunDeps.tier). */
  tier?: string;
  /** Ends the model calls still open and says what all of them used. */
  spent?: () => Promise<ApiUsage | undefined>;
  /** The engine. Tests give their own. */
  run?: (args: Record<string, unknown>, deps: TripRunDeps) => Promise<TripRun>;
  limitMs?: number;
}

type Ending = { how: 'done'; result: TripRun } | { how: 'failed' } | { how: 'stopped' } | { how: 'late' };

export const runPlanTrip = async (
  given: Record<string, unknown>,
  deps: PlanTripDeps,
  signal?: AbortSignal,
  live?: ToolLive
): Promise<ToolExecResult> => {
  const { newTrip, ...args } = given ?? {};
  let soFar: TripBoardData | undefined;
  // Follows the person's stop, and fires when the answer below no longer waits for the engine.
  const over = new AbortController();
  const research = async (): Promise<TripRun> => {
    const run = deps.run ?? (await import('./engine.js')).runTrip;
    return run(args, {
      ask: deps.ask,
      signal: signal ? AbortSignal.any([signal, over.signal]) : over.signal,
      home: deps.home,
      ...(deps.tier ? { tier: deps.tier } : {}),
      ...(deps.trip && newTrip !== true ? { base: baseOf(deps.trip) } : {}),
      onStep: (e) => live?.step({ phase: e.phase, tool: e.step, ok: e.ok, summary: e.summary }),
      onBoard: (board) => {
        soFar = board;
        live?.artifact(0, { type: 'trip_board', data: board });
      }
    });
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped: (() => void) | undefined;
  const ending = await Promise.race<Ending>([
    research().then((result) => ({ how: 'done' as const, result }), () => ({ how: signal?.aborted ? ('stopped' as const) : ('failed' as const) })),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ how: 'late' }), deps.limitMs ?? TRIP_LIMIT_MS);
    }),
    new Promise((resolve) => {
      stopped = () => resolve({ how: 'stopped' });
      if (signal?.aborted) stopped();
      else signal?.addEventListener('abort', stopped, { once: true });
    })
  ]);
  clearTimeout(timer);
  if (stopped) signal?.removeEventListener('abort', stopped);
  over.abort();
  const usage = await deps.spent?.().catch(() => undefined);

  if (ending.how === 'done') {
    const { result } = ending;
    if (result.ok === false) return { content: result.say, failure: result.down ? 'provider' : 'input', usage };
    const ready = `Trip board ready: ${onScreen(result.board)}.`;
    return { content: `${ready}\n${HOW_IT_STANDS}\n\n${result.digest}`, ...(result.kept ? { kept: `${ready}\n${result.kept}` } : {}), ...cardsAndSources(result.board), usage };
  }
  if (ending.how === 'stopped') {
    return { content: 'Stopped before the plan was finished.', ...(soFar ? cardsAndSources(settledBoard(soFar, 'Stopped before this was looked up')) : {}), usage };
  }
  if (soFar) {
    const board = settledBoard(soFar, 'This did not finish. Ask again to try once more');
    return {
      content: `Part of a trip board: ${onScreen(board)}. The research did not finish.\n${HOW_IT_STANDS}\n\n${sectionsInWords(board)}`,
      ...cardsAndSources(board),
      notice: { level: 'warn', message: 'The trip research did not finish, so some sections are empty.', fix: 'Ask again to look up the rest.' },
      usage
    };
  }
  return {
    content: 'No plan: the trip research did not work this time, and nothing was found. No fare, timetable or itinerary is known. Trying again may work.',
    failure: 'provider',
    notice: { level: 'error', message: 'The trip planner did not answer.', fix: 'Try again in a moment.' },
    usage
  };
};
