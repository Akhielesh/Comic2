// Client feature module: series and collections (PUB-2, PUB-3; cards: next_issue, collection). Registered through ../features.ts (contract §13.2). The card
// loads its folder on first use, so no first load carries it.

import React from 'react';
import type { CardProps, FeatureModule } from '../extensions';

const NextIssueChatCard = React.lazy(() => import('./NextIssueCard'));
const CollectionChatCard = React.lazy(() => import('./CollectionCard'));
const LazyCollectionCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(React.Suspense, { fallback: null }, React.createElement(CollectionChatCard, { card: card as never, message, studio } as never));
const LazyNextIssueCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(React.Suspense, { fallback: null }, React.createElement(NextIssueChatCard, { card: card as never, message, studio } as never));

export const feature: FeatureModule = {
  cards: [
    { type: 'next_issue', Component: LazyNextIssueCard },
    // PUB-3: the Director's make_collection card.
    { type: 'collection', Component: LazyCollectionCard }
  ]
};
