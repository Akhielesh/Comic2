// The trip a chat is about, for the next message (ChatRequest.trip): the newest trip board in the chat, on the dates the
// person left the slider at, with the names of what they picked. The research itself stays here; the server needs only
// enough to change the trip ("make it 7 nights") and checks every field again (server/src/ai/trip/tripContext.ts).
import type { ChatArtifact } from '../apiTypes';
import { datesOf, findMarks, pickedNames, readTripBoard, researchOf } from '../shared/board/data/tripBoard';
import type { DatasetShapes } from '../shared/board/data/types';
import { TRIP_CONTEXT_LIMITS, type TripChatContext } from '../shared/trip/context';
import type { TripBoardData, TripBrief, TripWhen } from '../shared/trip/types';
import { firstWhen, onTheirWays } from '../shared/trip/when';
import { getDataset } from './board/datasets';
import { settleTripDates, tripBoardFor } from './board/tripBoard';

type Turn = { artifacts?: ChatArtifact[] };
/** What the person did with a trip that is saved as a board. */
export type TripChoices = Pick<TripChatContext, 'when' | 'air' | 'picked'> & { brief?: TripBrief };

/** The newest trip board in the chat, or null. */
export const newestTripBoard = (turns: readonly Turn[]): TripBoardData | null => {
  for (let i = turns.length - 1; i >= 0; i--) {
    const cards = turns[i].artifacts ?? [];
    for (let n = cards.length - 1; n >= 0; n--) {
      const board = cards[n].type === 'trip_board' ? readTripBoard(cards[n].data) : null;
      if (board) return board;
    }
  }
  return null;
};

/** The nights the ways there take, by the flights they picked and the ones they put away. Undefined when they take none. */
const airOf = (board: TripBoardData, choice: TripWhen, picked?: ReadonlySet<string>, hidden?: ReadonlySet<string>): TripChatContext['air'] => {
  const { lands, early, onward } = onTheirWays(board, choice, picked, hidden).when;
  return lands || onward ? { ...(lands ? { lands } : {}), ...(early ? { early } : {}), ...(onward ? { onward } : {}) } : undefined;
};

/** The dates and picks on the saved board of a trip. Dates nobody has moved are left out. */
export const savedTripChoices = (tripId: string): TripChoices | null => {
  // The slider may still be resting from a move made a moment ago.
  settleTripDates();
  const at = tripBoardFor(tripId);
  const dataset = at ? getDataset(at.datasetId) : null;
  if (dataset?.kind !== 'tripboard') return null;
  const saved = dataset.data as DatasetShapes['tripboard'];
  const board = researchOf(saved);
  if (!board) return null;
  const dates = datesOf(saved, board.brief);
  const marks = findMarks(saved, board);
  const air = airOf(board, dates.when, marks.picked, marks.hidden);
  const picked = pickedNames(board, marks.picked);
  return { brief: board.brief, ...(dates.from === 'you' ? { when: dates.when } : {}), ...(air ? { air } : {}), ...(picked.length ? { picked } : {}) };
};

const cut = (list: string[]): string[] => list.slice(0, TRIP_CONTEXT_LIMITS.list).map((s) => s.slice(0, TRIP_CONTEXT_LIMITS.word));
const size = (c: TripChatContext): number => JSON.stringify(c).length;

export const tripContextOf = (turns: readonly Turn[], choicesFor: (tripId: string) => TripChoices | null = savedTripChoices): TripChatContext | undefined => {
  const board = newestTripBoard(turns);
  if (!board) return undefined;
  const choices = choicesFor(board.tripId);
  // The same trip planned again in another chat is newer on its board than in this one.
  const b = choices?.brief ?? board.brief;
  const air = choices ? choices.air : airOf(board, firstWhen(b));
  const context: TripChatContext = {
    tripId: board.tripId,
    brief: { ...b, interests: cut(b.interests), mustDo: cut(b.mustDo), avoid: cut(b.avoid), assumed: cut(b.assumed) },
    ...(choices?.when ? { when: choices.when } : {}),
    ...(air ? { air } : {}),
    ...(choices?.picked?.length ? { picked: choices.picked.slice(0, TRIP_CONTEXT_LIMITS.picked).map((s) => s.slice(0, TRIP_CONTEXT_LIMITS.word)) } : {})
  };
  if (size(context) <= TRIP_CONTEXT_LIMITS.chars) return context;
  // What the plan can do without goes first; where, when and what they eat stay.
  const { picked: _picked, ...rest } = context;
  const lean: TripChatContext = { ...rest, brief: { ...rest.brief, interests: [], avoid: [], assumed: [], title: rest.brief.title.slice(0, TRIP_CONTEXT_LIMITS.title) } };
  return size(lean) <= TRIP_CONTEXT_LIMITS.chars ? lean : undefined;
};
