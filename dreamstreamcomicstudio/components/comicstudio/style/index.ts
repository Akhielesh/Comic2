// Client feature module: Your drawings lead (style-from-drawings.md). Registered once in ../features.ts, after Handmade
// Books (the newest folders sit at the end; Comic History stays last).
//
// The Look card in the conversation: the read of the drawings posts it (server/src/comic/style/readRun.ts). An older
// one settles to its line (shared/comic/settle.ts summaryOf 'look': "What I learned · <name>"); the Style tab and the
// Style panel keep the live card inside "Your drawings".
//
// The Style check (§ Same hand): page 1 of a run missed the drawings in Exactly, so the run paused on it
// (server/src/comic/jobs.ts posts it). "Your drawings ↔ Page 1" with Redraw closer, Keep going and Change the look; it
// settles once the person chose or page 1 passed (shared/comic/settle.ts 'style_check').

import type { FeatureModule } from '../extensions';
import { LookChatCard } from './LookCard';
import { StyleCheckChatCard } from './StyleCheckChatCard';

export const feature: FeatureModule = {
  cards: [
    { type: 'look', Component: LookChatCard },
    { type: 'style_check', Component: StyleCheckChatCard }
  ]
};

export { LookCard, LookChatCard } from './LookCard';
export { StyleCheckCard } from './StyleCheckCard';
export { StyleCheckChatCard } from './StyleCheckChatCard';
