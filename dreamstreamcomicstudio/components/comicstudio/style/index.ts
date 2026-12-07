// Client feature module: Your drawings lead (style-from-drawings.md). Registered once in ../features.ts, after Handmade
// Books (the newest folders sit at the end; Comic History stays last).
//
// The Look card in the conversation: the read of the drawings posts it (server/src/comic/style/readRun.ts). An older
// one settles to its line (shared/comic/settle.ts summaryOf 'look': "What I learned · <name>"); the Style tab and the
// Style panel keep the live card inside "Your drawings".
//
// "Can't use that one" (STY-4): the source_note card a refusal posts (one sentence and the closest looks, each a free
// tap; style/BlockedImageNote.tsx). It settles like a notice (shared/comic/settle.ts).
//
// The Style check (§ Same hand): page 1 of a run missed the drawings in Exactly, so the run paused on it
// (server/src/comic/jobs.ts posts it). "Your drawings ↔ Page 1" with Redraw closer, Keep going and Change the look; it
// settles once the person chose or page 1 passed (shared/comic/settle.ts 'style_check').

import type { FeatureModule } from '../extensions';
import { SourceNoteChatCard } from './BlockedImageNote';
import { LookChatCard } from './LookCard';
import { StyleCheckChatCard } from './StyleCheckChatCard';

export const feature: FeatureModule = {
  cards: [
    { type: 'look', Component: LookChatCard },
    { type: 'source_note', Component: SourceNoteChatCard },
    { type: 'style_check', Component: StyleCheckChatCard }
  ]
};

export { LookCard, LookChatCard } from './LookCard';
export { BlockedImageNote, SourceNoteChatCard } from './BlockedImageNote';
export { StyleCheckCard } from './StyleCheckCard';
export { StyleCheckChatCard } from './StyleCheckChatCard';
