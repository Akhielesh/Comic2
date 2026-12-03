// Client feature module: Handmade Books (the Book bench). Registered once, at the end of ../features.ts.
//
// The header slot (HandmadeSlot.tsx) shows "Handmade book" once the comic is one and hosts the bench, which loads on
// demand (a comic that is not a handmade book never downloads the bench, the cleanup or its worker). The ways in call
// `openHandmadeBench()`: New comic's third start (the comic opens on its empty book), the empty conversation's
// "Bring a handmade book", and the composer's "Use these photos" (HandmadeNudge).

import { handmadePlanSummary } from '../../../shared/comic/settle';
import type { FeatureModule } from '../extensions';
import { HandmadePlanCard } from './HandmadePlanCard';
import { HandmadeSlot } from './HandmadeSlot';

export const feature: FeatureModule = {
  // After the usage meter (220), before Read (300).
  headerSlots: [{ id: 'handmade', order: 260, Component: HandmadeSlot }],
  // The storyboard's card in the conversation (conversation/cards/CardRenderer.tsx renders registered cards).
  cards: [
    {
      type: 'handmade_plan',
      Component: HandmadePlanCard,
      settledSummary: (card: { pages?: number; words?: number }) => handmadePlanSummary(card)
    }
  ]
};

export { HandmadeSlot, OPEN_HANDMADE_EVENT, openHandmadeBench } from './HandmadeSlot';
export { HandmadeNudge } from './HandmadeNudge';
export { HandmadePlanCard } from './HandmadePlanCard';
