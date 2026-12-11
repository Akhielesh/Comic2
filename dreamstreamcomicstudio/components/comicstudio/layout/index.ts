// Client feature module: page layouts (LAY-1; docs/features/page-compositions.md). Registered once in ../features.ts,
// after Your drawings lead (the newest folder sits at the end; the pro editor's group and Comic History follow).
//
// The layout card in the conversation (card 'layout_change'): what the Director's set_page_layout, shuffle_layout or
// arrange_book changed, before → after, with one Undo. The folder loads lazily (the Layout sheet, the family sheet and
// Fix a panel open from their buttons), so the card registers a thin wrapper that loads it on first use. An older card
// settles to its line (shared/comic/settle.ts 'layout_change') without loading anything.

import React, { Suspense } from 'react';
import type { CardProps, FeatureModule } from '../extensions';

const LayoutChangeChatCard = React.lazy(() => import('./LayoutChangeCard'));
// VIS-5: a panel redraw the Director started lands with the Change card (Before/After, Keep, Back, Try another).
const ChatChangeCard = React.lazy(() => import('./direct/ChatChangeCard'));

const LazyLayoutChangeCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(Suspense, { fallback: null }, React.createElement(LayoutChangeChatCard, { card: card as never, message, studio } as never));
const LazyChatChangeCard: React.FC<CardProps> = ({ card, message, studio }) =>
  React.createElement(Suspense, { fallback: null }, React.createElement(ChatChangeCard, { card: card as never, message, studio } as never));

export const feature: FeatureModule = {
  cards: [
    { type: 'layout_change', Component: LazyLayoutChangeCard },
    { type: 'change', Component: LazyChatChangeCard }
  ]
};
