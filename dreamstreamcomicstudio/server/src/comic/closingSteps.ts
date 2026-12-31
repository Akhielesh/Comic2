// The comic's own next steps under a Director reply that brought none of its own (docs/features/simple-creation.md §
// Chips): whole steps with their price on them, never bare words that turn out to spend ("Redraw the changed pages").
// None while the reply asks something open (an unanswered question, an open approval…), and never more than this voice
// shows (shared/comic/chipPolicy.ts). Under a complaint, or the review, they are the way to mend that, then reading.

import { type Card, type ComicDoc, type NextStep } from '../../../shared/comic/doc.js';
import { COVER_REF } from '../../../shared/comic/review/card.js';
import type { StudioAction } from '../../../shared/comic/ops.js';
import { chipPolicy } from '../../../shared/comic/chipPolicy.js';
import type { Voice } from '../../../shared/comic/voice.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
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
  prices?: PriceBook;
  /** What the person said is wrong: page ids, and the cover as COVER_REF. Absent for the whole comic, or no complaint. */
  about?: readonly string[];
}

/** What the reply finds fault with: named, or read from the review's card on it (no names there: the whole comic). */
const faultOf = (cards: readonly Card[]): readonly string[] | undefined => {
  const card = cards.find((c) => c.type === 'review');
  return card?.type === 'review' ? (card.about ?? []) : undefined;
};

/** Whether a paid step draws pictures a complaint named and no other (page ids, and the cover as COVER_REF). */
export const drawsNamed = (doc: ComicDoc, action: StudioAction, about: readonly string[]): boolean => {
  switch (action.type) {
    case 'render_cover':
      return about.includes(COVER_REF);
    case 'edit_page':
    case 'fix_panel':
      return about.includes(action.pageId);
    case 'render_pages': {
      // Without pages named it draws what is missing or changed. One picture more than was named is one nobody asked to pay for.
      const pages = drawTargets(doc, action);
      return pages.length > 0 && pages.every((p) => about.includes(p.id)) && (!action.includeCover || about.includes(COVER_REF));
    }
    default:
      return false;
  }
};

/** "Your book" on the reply has the draw button for the whole book, or for the cover: no chip sells the same beside it. */
const soldOnCard = (cards: readonly Card[], step: NextStep): boolean =>
  (step.action?.type === 'render_pages' || step.action?.type === 'render_cover') && cards.some((c) => c.type === 'breakdown' && !c.gateId && !c.pageIds?.length);

export const closingSteps = ({ after, shown, cards, voice, byok, prices, about = faultOf(cards) }: ClosingStepsInput): NextStep[] =>
  chipPolicy(
    nextStepsFor(after, { voice, byok, prices, ...(about ? { about } : {}) }).filter((s) => !soldOnCard(cards, s)),
    { voice, cards: [...cards], doc: shown }
  );
