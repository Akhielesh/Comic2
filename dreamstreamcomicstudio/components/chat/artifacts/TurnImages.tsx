import React, { useMemo } from 'react';
import type { ChatArtifact, ChatToolImage } from '../../../apiTypes';
import { ChatArtifacts } from './ChatArtifacts';
import { imagesToArtifacts } from './imageResults.model';

/**
 * A turn's plain picture list, drawn as image results cards: old chats, made pictures, a recipe photo, a plot.
 * A picture the turn's own image results card already shows is not drawn again.
 */
export const TurnImages: React.FC<{ images?: ChatToolImage[]; artifacts?: ChatArtifact[] }> = ({ images, artifacts }) => {
  const cards = useMemo(() => imagesToArtifacts(images, artifacts), [images, artifacts]);
  return cards.length ? <ChatArtifacts artifacts={cards} /> : null;
};
