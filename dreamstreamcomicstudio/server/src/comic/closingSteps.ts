// The comic's own next steps under a Director reply that brought none of its own (docs/features/simple-creation.md §
// Chips): whole steps with their price on them, never bare words that turn out to spend ("Redraw the changed pages").
// None while the reply asks something open (an unanswered question, an open approval…), and never more than this voice
// shows (shared/comic/chipPolicy.ts).

import type { Card, ComicDoc, NextStep } from '../../../shared/comic/doc.js';
import { chipPolicy } from '../../../shared/comic/chipPolicy.js';
import type { Voice } from '../../../shared/comic/voice.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import { COVER_REF } from '../../../shared/comic/review/card.js';
import { drawTargets, nextStepsFor } from './jobs.js';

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
  /** What the person said is wrong: page ids, and the cover as COVER_REF. Absent for the whole comic, or no complaint. */
  about?: readonly string[];
}

/** Pays for a page, or the cover, that the complaint does not name. */
const elsewhere = (doc: ComicDoc, s: NextStep, about: readonly string[]): boolean =>
  s.action?.type === 'render_cover' ? !about.includes(COVER_REF) : s.action?.type === 'render_pages' && !drawTargets(doc, s.action).every((p) => about.includes(p.id));

export const closingSteps = ({ after, shown, cards, voice, byok, prices, about }: ClosingStepsInput): NextStep[] =>
  chipPolicy(
    nextStepsFor(after, { voice, byok, prices }).filter((s) => !about || !elsewhere(after, s, about)),
    { voice, cards: [...cards], doc: shown }
  );
