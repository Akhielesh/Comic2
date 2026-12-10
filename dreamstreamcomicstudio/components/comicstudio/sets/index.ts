// Client feature module: series (PUB-2; cards: next_issue). Registered through ../features.ts (contract §13.2). The card
// loads its folder on first use, so no first load carries it.

import React from 'react';
import type { CardProps, FeatureModule } from '../extensions';

const NextIssueChatCard = React.lazy(() => import('./NextIssueCard'));
const LazyNextIssueCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(React.Suspense, { fallback: null }, React.createElement(NextIssueChatCard, { card: card as never, message, studio } as never));

export const feature: FeatureModule = {
  cards: [{ type: 'next_issue', Component: LazyNextIssueCard }]
};
