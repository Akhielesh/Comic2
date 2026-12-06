// Client feature module: Your drawings lead (style-from-drawings.md). Registered once in ../features.ts, after Handmade
// Books (the newest folders sit at the end; Comic History stays last).
//
// The Look card in the conversation: the read of the drawings posts it (server/src/comic/style/readRun.ts). An older
// one settles to its line (shared/comic/settle.ts summaryOf 'look': "What I learned · <name>"); the Style tab and the
// Style panel keep the live card inside "Your drawings".

import type { FeatureModule } from '../extensions';
import { LookChatCard } from './LookCard';

export const feature: FeatureModule = {
  cards: [{ type: 'look', Component: LookChatCard }]
};

export { LookCard, LookChatCard } from './LookCard';
