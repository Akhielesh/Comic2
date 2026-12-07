// The Book bench's look card: "Drawn like the cover", with the drawing-only board (no rules, no title, no name), the
// artist's measured crayons as swatches (the comic's own colour, inside ART_SCOPE; never beside a price) and "thick
// marker · crayon fill · lined paper". Change opens the studio's style picker. A book with no drawings offers "Pick a
// look" or "Snap a drawing".
//
// One Look card for the app (style-from-drawings.md § The Look card): this is style/LookCard.tsx's 'handmade' variant.

import React from 'react';
import { LookCard as OneLookCard, type HandmadeLookCardProps } from '../style/LookCard';

export type LookCardProps = Omit<HandmadeLookCardProps, 'variant'>;

export function LookCard(props: LookCardProps) {
  return <OneLookCard variant="handmade" {...props} />;
}
