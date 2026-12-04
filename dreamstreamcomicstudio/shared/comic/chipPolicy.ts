// How many next-step chips a reply offers, and when it offers none (docs/features/simple-creation.md § Chips).
// Chips never stack under an open question, an open Approve or a plan of work waiting for its Approve: the card is the
// one thing to answer. Otherwise the voice caps them (young 2, simple 2, balanced 3, detailed 4). Pure; the server runs
// a reply's suggestions through it and the client runs whatever it would show.

import type { Card, ComicDoc } from './doc.js';
import { VOICES, voiceProfile, type Voice } from './voice.js';

/** The chips each voice offers: read from the one profile (voiceProfile), never a second copy of the numbers. */
export const CHIP_CAPS: Readonly<Record<Voice, number>> = Object.fromEntries(VOICES.map((v) => [v, voiceProfile(v).chips])) as Record<Voice, number>;

/** The doc state a card's openness reads (the open gate, the plan of work). */
export type ChipDocView = Pick<ComicDoc, 'gate' | 'workPlan'> | null | undefined;

/** A card that waits for the person's answer (its own buttons are the next step). */
export const isBlockingCard = (card: Card | null | undefined, doc: ChipDocView): boolean => {
  if (!card || typeof card !== 'object') return false;
  switch (card.type) {
    case 'options':
      return !(Array.isArray(card.answered) && card.answered.length);
    case 'gate':
      return !!doc?.gate && doc.gate.id === card.gateId && doc.gate.status === 'open';
    case 'work_plan':
      return !card.closed && !!doc?.workPlan && doc.workPlan.id === card.planId && doc.workPlan.status === 'proposed';
    case 'draft_offer':
      return !card.answer;
    case 'conflict':
      return Array.isArray(card.items) && card.items.some((item) => item && !item.resolved);
    default:
      return false;
  }
};

export interface ChipPolicyInput {
  voice: Voice;
  /** The reply's cards (pass only the ones still showing live: a settled card blocks nothing). */
  cards?: readonly (Card | null | undefined)[];
  doc?: ChipDocView;
}

/** The chips a reply may show: none under a blocking card, else the voice's cap (order kept). */
export const chipPolicy = <T>(chips: readonly T[], input: ChipPolicyInput): T[] => {
  if (!Array.isArray(chips) || !chips.length) return [];
  if ((input.cards || []).some((c) => isBlockingCard(c, input.doc))) return [];
  return chips.slice(0, CHIP_CAPS[input.voice] ?? CHIP_CAPS.balanced);
};
