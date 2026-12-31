// Client feature module: the review in the chat (docs/features/comic-studio-v4.md § 6.11 In the chat). Registered once in
// ../../../features.ts. The card loads when a conversation first shows one; a settled card reads its line from
// shared/comic/settle.ts.

import React, { Suspense } from 'react';
import type { CardProps, FeatureModule } from '../../../extensions';

const Card = React.lazy(() => import('./ReviewCard')) as unknown as React.ComponentType<CardProps>;
const LazyReviewCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(Suspense, { fallback: null }, React.createElement(Card, { card, message, studio }));

export const feature: FeatureModule = { cards: [{ type: 'review', Component: LazyReviewCard }] };
