// Client feature module: structure by conversation (docs/features/comic-studio-v4.md § Change the structure): the pages
// before and after a change, the versions of a page, and the Director's ideas. Registered once in ../../../features.ts.
// Each card loads when a conversation first shows one; a settled card reads its line from shared/comic/settle.ts.

import React, { Suspense } from 'react';
import type { CardProps, FeatureModule } from '../../../extensions';

const lazyCard = (load: () => Promise<{ default: React.ComponentType<never> }>): React.FC<CardProps> => {
  const Card = React.lazy(load);
  const LazyCard: React.FC<CardProps> = ({ card, message, studio }) => React.createElement(Suspense, { fallback: null }, React.createElement(Card, { card, message, studio } as never));
  return LazyCard;
};

export const feature: FeatureModule = {
  cards: [
    { type: 'structure_change', Component: lazyCard(() => import('./StructureCard') as never) },
    { type: 'variations', Component: lazyCard(() => import('./VariationsCard') as never) },
    { type: 'ideas', Component: lazyCard(() => import('./IdeasCard') as never) }
  ]
};
