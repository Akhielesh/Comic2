// The five "Needs you" reasons (attention.ts NeedsWhy) in the studio's plain words: one source for the alert toasts
// (services/alerts/copy.ts) and Chat's comic status (chatLink.ts), so the same comic waiting on the same thing reads
// the same in a toast and in Chat. English chrome (decision 24); no price and no money word, for anyone.

import type { NeedsWhy } from './attention.js';

export const NEEDS_WORDS: Readonly<Record<NeedsWhy, string>> = {
  approval: 'Waiting for your OK',
  question: 'The Director has a question',
  credit: 'Waiting for a top-up or another key',
  plan: 'Your page plan is ready for your OK',
  style: 'Looks are ready to pick from'
};
