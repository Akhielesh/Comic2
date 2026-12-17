// Client feature module: publishing and the Share sheet (cards: publish, share, release_look; header slot: share).
// Owner: P1-PUBLISH. Registered through ../features.ts (contract §13.2). The release look card (PUB-1, the Director's
// design_release) loads its folder (components/comicstudio/publish) on first use, so no first load carries it.

import React from 'react';
import type { CardProps, FeatureModule } from '../extensions';
import { PublishCard } from './PublishCard';
import { ShareButton } from './ShareButton';
import { ShareCardView } from './ShareCardView';
import { HeaderFitContext } from '../mobile/shell/headerFit';

const ShareHeaderSlot: React.FC<{ studio: import('../types').StudioController; compact: boolean }> = ({ studio, compact }) => {
  // A narrow phone header moves Share into ⋯ (mobile/shell/headerFit.ts): then the slot keeps only the sheet.
  const { shareInMenu } = React.useContext(HeaderFitContext);
  return React.createElement(ShareButton, { studio, compact, inMenu: shareInMenu });
};

const ReleaseLookChatCard = React.lazy(() => import('../publish/ReleaseLookCard'));
const LazyReleaseLookCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(React.Suspense, { fallback: null }, React.createElement(ReleaseLookChatCard, { card: card as never, message, studio } as never));

export const feature: FeatureModule = {
  cards: [
    { type: 'publish', Component: PublishCard },
    { type: 'share', Component: ShareCardView },
    { type: 'release_look', Component: LazyReleaseLookCard }
  ],
  headerSlots: [{ id: 'share', order: 10, Component: ShareHeaderSlot }]
};

export { ShareButton, openShareSheet, shareStatus, shareStatusWords, OPEN_SHARE_EVENT } from './ShareButton';
export { ShareSheet } from './ShareSheet';
export { LinkPreviewMock } from './LinkPreviewMock';
export { ShareStats } from './ShareStats';
export { QrCode } from './QrCode';
export { usePublicComic, readShareBoot } from './usePublicComic';
export { useShareCapabilities } from './useShareCapabilities';
