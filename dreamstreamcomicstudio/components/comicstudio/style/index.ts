// Client feature module: Your drawings lead (style-from-drawings.md). Registered once in ../features.ts, after Handmade
// Books (the newest folders sit at the end; Comic History stays last).
//
// The Look card in the conversation: the read of the drawings posts it (server/src/comic/style/readRun.ts). An older
// one settles to its line (shared/comic/settle.ts summaryOf 'look': "What I learned · <name>"); the Style tab and the
// Style panel keep the live card inside "Your drawings".
//
// "Can't use that one" (STY-4): the source_note card a refusal posts (one sentence and the closest looks, each a free
// tap; style/BlockedImageNote.tsx). It settles like a notice (shared/comic/settle.ts).

import type { FeatureModule } from '../extensions';
import { SourceNoteChatCard } from './BlockedImageNote';
import { LookChatCard } from './LookCard';

export const feature: FeatureModule = {
  cards: [
    { type: 'look', Component: LookChatCard },
    { type: 'source_note', Component: SourceNoteChatCard }
  ]
};

export { LookCard, LookChatCard } from './LookCard';
export { BlockedImageNote, SourceNoteChatCard } from './BlockedImageNote';
