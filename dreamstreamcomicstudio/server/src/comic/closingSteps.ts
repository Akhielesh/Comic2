// The comic's own next steps under a Director reply that brought none of its own (docs/features/simple-creation.md §
// Chips): whole steps with their price on them, never bare words that turn out to spend ("Redraw the changed pages").
// None while the reply asks something open (an unanswered question, an open approval…), and never more than this voice
// shows (shared/comic/chipPolicy.ts).

import type { Card, ComicDoc, NextStep } from '../../../shared/comic/doc.js';
import { chipPolicy } from '../../../shared/comic/chipPolicy.js';
import type { Voice } from '../../../shared/comic/voice.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import { nextStepsFor } from './jobs.js';

export interface ClosingStepsInput {
  /** The comic after the turn's own changes. */
  after: ComicDoc;
  /** The same comic with the reply's Book card on it (what the person sees beside the chips). */
  shown: ComicDoc;
  /** The cards on this reply. */
  cards: readonly Card[];
  voice: Voice;
  byok: boolean;
  prices: PriceBook;
}

export const closingSteps = ({ after, shown, cards, voice, byok, prices }: ClosingStepsInput): NextStep[] =>
  chipPolicy(nextStepsFor(after, { voice, byok, prices }), { voice, cards: [...cards], doc: shown });
