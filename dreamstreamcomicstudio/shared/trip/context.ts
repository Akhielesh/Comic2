// The trip a chat is about, as the client sends it with a message: enough to change the trip ("make it 7 nights")
// without sending the board, whose research stays on the person's side. The server checks every field again
// (server/src/ai/trip/tripContext.ts).

import type { TripBrief, TripWhen } from './types.js';

export interface TripChatContext {
  tripId: string;
  brief: TripBrief;
  /** Where the person left the time slider, when that is not where the board opened. */
  when?: TripWhen;
  /** The nights the ways there take on those dates, as the board counts them (onTheirWays). The server has no flights to read them off. */
  air?: Pick<TripWhen, 'lands' | 'early' | 'onward'>;
  /** Names of the stays, places and rides they picked on the board. */
  picked?: string[];
}

export const TRIP_CONTEXT_LIMITS = {
  /** Characters of JSON, brief included. A long trip with every list full is under this. */
  chars: 8_000,
  picked: 12,
  /** Entries in one of the brief's lists. */
  list: 12,
  word: 80,
  title: 120,
  /** Their words about food: an allergy said on top of the rest must not be cut off. */
  note: 400
} as const;
