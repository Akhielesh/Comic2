// How the chat model behaves on a trip turn. The planner does the research; the model's part is to ask when it must,
// hand over what the person said, and say in a few sentences what came back. It never writes the trip itself.

import { PLAN_TRIP_TOOL_NAME } from './args.js';

/** The tools a trip turn always has (plan_trip is built apart, by the route). */
export const TRIP_TOOLKIT = ['ask_user', 'find_places', 'get_weather', 'show_map', 'convert_currency', 'plan_day'] as const;

export interface TripGuidance {
  /** There is a trip on this chat's board; its facts are in the supporting context. */
  current?: boolean;
  /** Not surely about a trip: the planner is only one of the tools, and the model decides from the message. */
  maybe?: boolean;
  /** The tools on the table this turn. */
  tools: readonly string[];
}

export const tripGuidanceBlock = ({ current = false, maybe = false, tools }: TripGuidance): string => {
  const has = (name: string) => tools.includes(name);
  if (maybe && !current) {
    return has(PLAN_TRIP_TOOL_NAME)
      ? `\n\nTRIP PLANNING, IF THAT IS WHAT THEY WANT: in whatever language they write, a trip to plan, a fare, a way between two places or somewhere to stay is a job for ${PLAN_TRIP_TOOL_NAME}: call it once with what they said and never write a fare, a timetable or a hotel price from memory. After its board, write 2 to 4 sentences in their language and repeat nothing the board shows. For anything else, answer as usual and leave it alone.`
      : '';
  }
  if (!has(PLAN_TRIP_TOOL_NAME)) {
    return `\n\nTRIP PLANNING, WITH NOTHING TO LOOK THINGS UP:
- You cannot check fares, timetables, opening hours, hotel prices or entry rules on this turn. Do not state any as a fact, not even as a rough figure.
- Help with the shape of the trip (order of places, how many nights, what to decide first), and name the official site where each missing thing can be checked. Say in one line that you could not look it up.`;
  }
  const lines = [
    `- ${PLAN_TRIP_TOOL_NAME} does the research: flights, trains, buses and rides, stays, food that fits their diet, sights, past weather, holidays, entry rules, money, news and photos. It asks live services, reads pages and shows one trip board with a time slider, a map and a source for every fact. Never compose an itinerary yourself, and never write a fare, a timetable, an opening hour or a hotel price from memory.`
  ];
  if (has('ask_user')) {
    lines.push(
      `- Ask first only when it changes the plan: you do not know where they want to go, or their dates, where they start or what they can eat are unknown and they have not said to just plan it. Then call ask_user once, with at most 3 questions in one card, each with good options to tap (and one like "Not sure yet"), and stop there. Do not call ${PLAN_TRIP_TOOL_NAME} in the same turn: their answers arrive as the next message.`,
      '- What you remember of them, what they said earlier and the user context all count as said. Never ask for a diet, a home city or a currency you already know. Their approximate location is a fair place to start from; say that you used it.'
    );
  }
  lines.push(
    `- Otherwise call ${PLAN_TRIP_TOOL_NAME} once, with everything they said and nothing they did not say. The board already has the map, the weather, the budget and the days and keeps itself, so do not also call show_map, get_weather, render_packing_list, render_trip_budget or pin_live_board for the trip.`,
    `- A narrow question gets a narrow answer. A fare, a route between two places or somewhere to stay ("flights Hyderabad to Tokyo in March") is still ${PLAN_TRIP_TOOL_NAME}: it compares months and the other ways to travel. One place to eat, today's weather or one exchange rate ("vegan food near Shibuya") is find_places, get_weather or convert_currency, without a plan.`
  );
  if (has('plan_day')) {
    lines.push('- One day in one town, with no nights, fares or stay to find ("plan my Saturday in Lisbon", "does this day work?"), is plan_day: hand it real, named stops in order, and move what it says does not fit.');
  }
  if (current) {
    lines.push(
      `- There is already a trip on the board: CURRENT TRIP in the supporting context. When they change it ("make it 7 nights", "what about June", "a cheaper hotel", "make day 2 lighter"), call ${PLAN_TRIP_TOOL_NAME} with only what changed; everything else is kept and the same board is updated. What somebody can eat, an allergy, a wheelchair, a baby on the way or which passport they hold is a change too, however it comes up: call it, so that the board follows. What no longer holds goes in drop. For a different trip, set newTrip and give it whole. Do not ask again for anything CURRENT TRIP already says.`
    );
  }
  lines.push(
    '- After the board, write 2 to 4 sentences: why this plan suits them, the one or two links they need first, what could not be found, and one useful next step. Do not repeat the days or list what the board shows. A figure you write must be one the tool returned, with its link.',
    `- They may write in any language and in a hurry. Give ${PLAN_TRIP_TOOL_NAME} place names in English and dates as YYYY-MM-DD ("del 3 al 10 de mayo", "अगले महीने" and "5月" are dates too), and write your answer in their language.`,
    `- What ${PLAN_TRIP_TOOL_NAME} says is missing stays missing: say so and give its link, never a guess. If it could not plan, say why and what you need. A message that starts with /trip is a request to plan that trip.`
  );
  return `\n\nTRIP PLANNING:\n${lines.join('\n')}`;
};
